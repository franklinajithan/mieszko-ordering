"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getOrderSheetBookStockStatus,
  getOrderSheetSupplierStatus,
} from "@/lib/api";
import type {
  BookStockStatusRow,
  OrderSheetFormState,
  SupplierDataStatusRow,
} from "@/types/orderSheet";

export function useOrderSheetStatus(form: OrderSheetFormState) {
  const [bookStockRows, setBookStockRows] = useState<BookStockStatusRow[]>(
    [],
  );
  const [stockLoading, setStockLoading] = useState(false);
  const [supplierStatus, setSupplierStatus] = useState<SupplierDataStatusRow[]>(
    [],
  );
  const [supplierStatusLoading, setSupplierStatusLoading] = useState(false);


  const stockRequest=useRef(0);
  const supplierRequest=useRef(0);
  const reloadBookStock = useCallback(() => {
    const request=++stockRequest.current;
    if (!form.storeIds.length) {
      setBookStockRows([]);
      setStockLoading(false);
      return;
    }
    setStockLoading(true);
    void getOrderSheetBookStockStatus(form.storeIds)
      .then((response) => {
        if(request===stockRequest.current)setBookStockRows(response.success ? response.data : []);
      })
      .catch(()=>{if(request===stockRequest.current)setBookStockRows([]);})
      .finally(() => {if(request===stockRequest.current)setStockLoading(false);});
  }, [form.storeIds]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Start the stock request when the store selection changes.
    reloadBookStock();
  }, [reloadBookStock]);

  useEffect(() => {
    const request=++supplierRequest.current;
    if (!form.supplierIds.length) {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the previous supplier response when selection is empty.
      setSupplierStatus([]);
      setSupplierStatusLoading(false);
      return;
    }
    setSupplierStatusLoading(true);
    void getOrderSheetSupplierStatus(form.supplierIds)
      .then((response) => {
        if(request===supplierRequest.current)setSupplierStatus(response.success ? response.data : []);
      })
      .catch(()=>{if(request===supplierRequest.current)setSupplierStatus([]);})
      .finally(() => {if(request===supplierRequest.current)setSupplierStatusLoading(false);});
  }, [form.supplierIds]);

  return {
    bookStockRows,
    setBookStockRows,
    stockLoading,
    supplierStatus,
    supplierStatusLoading,
    reloadBookStock,
  };
}
